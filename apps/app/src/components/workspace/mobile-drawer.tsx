"use client"

import * as React from "react"
import { usePathname } from "next/navigation"
import { MenuIcon, XIcon } from "lucide-react"
import { useTranslations } from "next-intl"

import { cn } from "@/lib/utils"

/**
 * The mobile drawer (Phase 2 responsiveness). Below lg the workspace sidebar
 * rides inside <DrawerPanel>, a fixed panel that slides in from the logical
 * START edge (so it mirrors perfectly in RTL — the transform is flipped by a
 * [dir="rtl"] rule in interaction.css, everything else is logical properties).
 * At lg and up the panel wrapper dissolves to `display: contents` and the
 * aside inside it is the desktop rail, byte-for-byte unchanged.
 *
 * The server keeps rendering the sidebar (it stays a server component); these
 * three small client pieces only carry the open state around it:
 * <DrawerToggle> is the hamburger in the header, <DrawerClose> the X inside
 * the drawer, and <DrawerPanel> the sliding shell with scrim, focus trap,
 * Esc/scrim-tap close, scroll lock, and route-change auto-close.
 *
 * Motion is transform/opacity only and collapses to an instant state change
 * under reduced motion via the global kill-switch in globals.css.
 */

const DrawerContext = React.createContext<{
  open: boolean
  setOpen: (open: boolean) => void
} | null>(null)

const useDrawer = () => {
  const ctx = React.useContext(DrawerContext)
  if (!ctx) throw new Error("Drawer pieces must render inside <DrawerProvider>")
  return ctx
}

/** Nullable twin of useDrawer, for pieces that live inside the drawer but
 *  must also work if mounted elsewhere — the guide closes the drawer before
 *  it starts pointing at the page (a tour running behind an open drawer
 *  confused everyone, founder). */
export const useDrawerControls = () => React.useContext(DrawerContext)

export const DrawerProvider = ({ children }: { children: React.ReactNode }) => {
  const [open, setOpen] = React.useState(false)
  const pathname = usePathname()

  // Navigating (tapping a nav link, signing out) closes the drawer; without
  // this the overlay would still cover the page a user just asked for. State
  // adjusted during render (the derive-from-props pattern), not in an effect.
  const [prevPathname, setPrevPathname] = React.useState(pathname)
  if (prevPathname !== pathname) {
    setPrevPathname(pathname)
    setOpen(false)
  }

  const value = React.useMemo(() => ({ open, setOpen }), [open])
  return <DrawerContext.Provider value={value}>{children}</DrawerContext.Provider>
}

/** The hamburger. Rendered in the header, hidden at lg+ by its caller. */
export const DrawerToggle = ({ className }: { className?: string }) => {
  const { open, setOpen } = useDrawer()
  const t = useTranslations("chrome")

  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label={t("menuOpen")}
      aria-controls="workspace-drawer"
      aria-expanded={open}
      className={cn(
        /* The redesign draws every chrome control as a circle: the hamburger
           that opens this panel and the X that closes it are the same 44px
           circle as the header's own buttons, wearing the CHROME plane's
           tokens and the client's wash under the pointer. */
        "flex size-11 shrink-0 items-center justify-center rounded-full bg-card text-foreground transition-colors duration-150 hover:bg-brand-wash hover:text-brand-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none",
        className
      )}
    >
      <MenuIcon className="size-6" aria-hidden />
    </button>
  )
}

/** The X inside the drawer, beside the org mark. Hidden at lg+ by its caller. */
export const DrawerClose = ({ className }: { className?: string }) => {
  const { setOpen } = useDrawer()
  const t = useTranslations("chrome")

  return (
    <button
      type="button"
      onClick={() => setOpen(false)}
      aria-label={t("menuClose")}
      className={cn(
        /* Same 44px circle as the hamburger that opened the panel — but this one
           lives INSIDE the drawer, which is the deep rail (ruling 1), so it
           wears the rail's tokens rather than the chrome plane's. On the old
           white panel it was a porcelain circle with navy ink; here that would
           be a porcelain circle with a navy ring nobody can find. */
        "flex size-11 shrink-0 items-center justify-center rounded-full bg-rail-accent text-rail-foreground transition-colors duration-150 hover:bg-rail-active hover:text-rail-active-foreground focus-visible:ring-2 focus-visible:ring-rail-foreground focus-visible:outline-none motion-reduce:transition-none",
        className
      )}
    >
      <XIcon className="size-6" aria-hidden />
    </button>
  )
}

const DESKTOP_QUERY = "(min-width: 64rem)"

const subscribeDesktop = (notify: () => void) => {
  const mq = window.matchMedia(DESKTOP_QUERY)
  mq.addEventListener("change", notify)
  return () => mq.removeEventListener("change", notify)
}

/** True at lg+ — where the panel is the rail, not an overlay. Server says true
 *  so the desktop first paint never flashes drawer dialog attributes.
 *
 *  Exported for the rail's collapsed state, which is a DESKTOP-only idea: below
 *  lg this same aside fills the drawer, where an icon-only column would be a
 *  56px panel on a 390px phone. One implementation, one media query, so the two
 *  cannot drift apart. */
export const useIsDesktop = () =>
  React.useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => true
  )

export const DrawerPanel = ({ children }: { children: React.ReactNode }) => {
  const { open, setOpen } = useDrawer()
  const panelRef = React.useRef<HTMLDivElement>(null)
  const restoreRef = React.useRef<HTMLElement | null>(null)
  const isDesktop = useIsDesktop()

  // Growing the window past lg while the drawer is open: drop the state so the
  // scrim and scroll lock never linger under the desktop rail. setState from a
  // media-query subscription callback, i.e. from the external system itself.
  React.useEffect(() => {
    const mq = window.matchMedia(DESKTOP_QUERY)
    const onChange = () => {
      if (mq.matches) setOpen(false)
    }
    mq.addEventListener("change", onChange)
    return () => mq.removeEventListener("change", onChange)
  }, [setOpen])

  const active = open && !isDesktop

  React.useEffect(() => {
    if (!active) return
    const panel = panelRef.current
    if (!panel) return

    restoreRef.current = document.activeElement as HTMLElement | null
    panel.focus({ preventScroll: true })

    const focusables = () =>
      Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      )

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        setOpen(false)
        return
      }
      if (event.key !== "Tab") return
      const els = focusables()
      if (els.length === 0) return
      const first = els[0]
      const last = els[els.length - 1]
      const current = document.activeElement as HTMLElement | null
      const inside = !!current && panel.contains(current)
      if (event.shiftKey) {
        if (!inside || current === first || current === panel) {
          event.preventDefault()
          last.focus()
        }
      } else if (!inside || current === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener("keydown", onKeyDown)
    const previousOverflow = document.documentElement.style.overflow
    document.documentElement.style.overflow = "hidden"

    return () => {
      document.removeEventListener("keydown", onKeyDown)
      document.documentElement.style.overflow = previousOverflow
      restoreRef.current?.focus?.()
    }
  }, [active, setOpen])

  return (
    <>
      {/* Scrim: tap anywhere outside to close. display:none at lg+ in CSS. */}
      <div
        aria-hidden
        data-open={active || undefined}
        onClick={() => setOpen(false)}
        className="workspace-scrim no-print"
      />
      <div
        ref={panelRef}
        id="workspace-drawer"
        tabIndex={-1}
        role={active ? "dialog" : undefined}
        aria-modal={active ? true : undefined}
        data-open={active || undefined}
        className="workspace-drawer outline-none"
      >
        {children}
      </div>
    </>
  )
}
