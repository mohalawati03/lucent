"use client"

import * as React from "react"
import { SearchIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { CommandPalette } from "./command-palette"

/**
 * The search box in the top bar (§8.11). It reads like a field but is a button:
 * clicking it, or pressing Cmd/Ctrl+K anywhere in the workspace, opens the
 * palette. The "/" shortcut from §8.16 opens it too, unless the caret is already
 * in a field. The keyboard hint resolves to ⌘K on a Mac and Ctrl K elsewhere,
 * computed after mount so the server and client first paint agree.
 */
export const SearchTrigger = () => {
  const t = useTranslations("property.search")
  const [open, setOpen] = React.useState(false)
  const [modKey, setModKey] = React.useState<string | null>(null)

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

      if ((event.key === "k" || event.key === "K") && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setOpen((prev) => !prev)
        return
      }
      // "/" to search (§8.16), but not while typing into a field.
      if (event.key === "/" && !event.metaKey && !event.ctrlKey && !inField) {
        event.preventDefault()
        setOpen(true)
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        /* Below sm: an icon-only button so the phone header holds hamburger,
           org name and the personal controls without body scroll. From sm: the
           field it always was, but min-w-0 so it actually SHRINKS instead of
           shoving the end cluster off the viewport. Height is keyed on the
           primary pointer like Button (32px under a mouse at any width, 44px
           on touch) — never on the viewport, so an iPad in landscape keeps a
           real touch target. Width stays viewport-keyed: that is layout, not
           touch sizing. */
        className="group flex h-8 w-11 shrink-0 items-center justify-center rounded-md border border-input bg-card text-sm text-muted-foreground transition-colors hover:border-ring hover:text-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none pointer-coarse:h-11 sm:w-full sm:min-w-0 sm:max-w-md sm:shrink sm:justify-start sm:gap-2 sm:px-2.5"
      >
        <SearchIcon className="size-4 shrink-0" aria-hidden />
        <span className="sr-only text-start sm:not-sr-only sm:flex-1 sm:truncate">
          {t("placeholder")}
        </span>
        {modKey && (
          /* dir="ltr": "Ctrl K" is a fixed LTR token pair; without it the RTL
             page reorders it to "K Ctrl". */
          <kbd
            dir="ltr"
            className="hidden shrink-0 items-center gap-0.5 rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-[0.7rem] leading-none text-muted-foreground sm:inline-flex"
          >
            {modKey}
            <span className="numeric">K</span>
          </kbd>
        )}
      </button>

      <CommandPalette open={open} onOpenChange={setOpen} />
    </>
  )
}
