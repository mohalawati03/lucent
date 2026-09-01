"use client"

import * as React from "react"
import { Dialog } from "radix-ui"
import { XIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { QUICK_ADD_EVENT } from "./create-menu"

/**
 * The workspace enhancements island (§8.16). One small client component mounted
 * once from the staff layout, carrying the interaction polish that has to live
 * above every page: the keyboard shortcuts that would otherwise have nowhere to
 * live ("n" for new, "?" for the help overlay — "/" and ⌘K already belong to the
 * search trigger, and are only listed here, never re-bound), and the help
 * overlay itself. Everything is inert while the caret is in a field,
 * reduced-motion-safe through the tokens in globals.css, RTL-correct through
 * logical properties, and marked no-print.
 *
 * ── the floating "+" is gone ────────────────────────────────────────────────
 *
 * It sat bottom-end above every page, duplicating the Create circle the redesign
 * put in the header — two buttons, the same four flows, one of them covering the
 * last rows of whatever table was underneath (which is why `main` used to carry
 * 96px of bottom padding below lg; that is gone with it). Nothing else depended
 * on it: it was rendered here and nowhere else, and it had no state of its own.
 *
 * THE SHORTCUT STAYS. "n" now dispatches QUICK_ADD_EVENT, which the header's
 * CreateMenu listens for and opens — so the keystroke reaches the same menu,
 * with the same four items, under the same permission test (`canQuickAdd` here
 * and `canCreate` in the layout are one expression: a property role on a
 * writable organisation). The help overlay still lists it.
 */

/** True when focus is in a text field, where our single-key shortcuts must sleep. */
const isTypingTarget = (target: EventTarget | null) => {
  const el = target as HTMLElement | null
  if (!el) return false
  return (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    el.isContentEditable
  )
}

export const WorkspaceEnhancements = ({
  canQuickAdd,
}: {
  /** Only property-role holders on a writable org get the `n` new affordance. */
  canQuickAdd: boolean
}) => {
  const t = useTranslations("shortcuts")

  const [helpOpen, setHelpOpen] = React.useState(false)
  // The search modifier is a property of the client platform (⌘ on a Mac, Ctrl
  // elsewhere), resolved after mount exactly like search-trigger.tsx so the
  // overlay lists the chord the header hint actually shows. "⌘" until then —
  // the dialog only opens on a keypress, well after mount.
  const [modKey, setModKey] = React.useState("⌘")

  React.useEffect(() => {
    // Same detection (and same shape) as search-trigger.tsx: a property of the
    // client platform, read once after mount.
    const detectModKey = () =>
      setModKey(/mac/i.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl")
    detectModKey()

    const onKeyDown = (event: KeyboardEvent) => {
      // A modifier means this belongs to some other shortcut (⌘K, browser, OS).
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (isTypingTarget(event.target)) return

      // "?" toggles the help overlay for everyone.
      if (event.key === "?") {
        event.preventDefault()
        setHelpOpen((prev) => !prev)
        return
      }
      // "n" opens the header's Create menu, but only where there is something
      // to add. The menu owns itself; this only knocks on its door.
      if ((event.key === "n" || event.key === "N") && canQuickAdd) {
        event.preventDefault()
        window.dispatchEvent(new Event(QUICK_ADD_EVENT))
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [canQuickAdd])

  return (
    <Dialog.Root open={helpOpen} onOpenChange={setHelpOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="no-print fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none" />
        <Dialog.Content className="no-print fixed start-1/2 top-1/2 z-50 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl border border-border bg-card p-5 shadow-2xl outline-none rtl:translate-x-1/2 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none">
          <div className="mb-4 flex items-center justify-between gap-4">
            <Dialog.Title className="heading text-base">{t("title")}</Dialog.Title>
            <Dialog.Close
              aria-label={t("close")}
              className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:size-11"
            >
              <XIcon className="size-4" aria-hidden />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">{t("description")}</Dialog.Description>
          <dl className="flex flex-col gap-2.5">
            <ShortcutRow keys={["/"]} label={t("search")} />
            <ShortcutRow keys={[modKey, "K"]} label={t("searchAlt")} />
            {canQuickAdd && <ShortcutRow keys={["n"]} label={t("new")} />}
            <ShortcutRow keys={["?"]} label={t("help")} />
            <ShortcutRow keys={["Esc"]} label={t("escape")} />
          </dl>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

const ShortcutRow = ({ keys, label }: { keys: string[]; label: string }) => (
  <div className="flex items-center justify-between gap-4">
    <dd className="order-2 text-sm text-muted-foreground">{label}</dd>
    {/* dir="ltr": key tokens are a Latin chord — RTL must keep Ctrl-then-K
        order, not mirror it. */}
    <dt dir="ltr" className="order-1 flex items-center gap-1">
      {keys.map((k) => (
        <kbd
          key={k}
          className="numeric inline-flex min-w-6 items-center justify-center rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-xs leading-none text-foreground"
        >
          {k}
        </kbd>
      ))}
    </dt>
  </div>
)
