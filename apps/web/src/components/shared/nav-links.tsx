"use client"

import * as React from "react"
import { ChevronDown } from "lucide-react"

import { Link, usePathname } from "@/i18n/navigation"
import { cn } from "@/lib/utils"

const navLinkClass =
  /* Ink, not the muted tone. The header glass is genuinely translucent now
     (55%), so over the dark journey band the muted Ice composited to 2.50:1.
     Ink holds 6.13:1 on that same bar and 17:1 over the hero, so the nav is
     readable on everything the page can put behind it. */
  "relative py-1 text-foreground/85 transition-colors hover:text-foreground focus-visible:text-foreground " +
  "after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:rounded-full after:origin-left rtl:after:origin-right after:scale-x-0 " +
  /* bg-current, sitewide rule: the underline wears the text's own hover
     colour (here, the ink the link brightens to), never a separate accent */
  "after:bg-current after:transition-transform after:duration-300 after:ease-out " +
  "hover:after:scale-x-100 focus-visible:after:scale-x-100"

export type NavItem = {
  label: string
  href: string
  /** A dropdown under the item (founder: "Live demo" lives under Platform). */
  children?: { label: string; hint: string; href: string }[]
}

/**
 * An item with children: the label still links to its own page, and the
 * panel opens on hover, on keyboard focus anywhere inside it, or from the
 * chevron button — and closes on leaving, on Escape, or on choosing a link.
 */
function NavDropdown({ item, active }: { item: NavItem; active: boolean }) {
  const [open, setOpen] = React.useState(false)
  const id = React.useId()
  const closeTimer = React.useRef<number | null>(null)

  const show = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current)
    setOpen(true)
  }
  const hide = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current)
    // a short grace so the pointer can cross the gap into the panel
    closeTimer.current = window.setTimeout(() => setOpen(false), 120)
  }

  return (
    <div
      className="relative"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) hide()
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false)
      }}
    >
      <span className="flex items-center gap-1">
        <Link
          href={item.href}
          aria-current={active ? "page" : undefined}
          className={cn(navLinkClass, active && "text-foreground after:scale-x-100")}
        >
          {item.label}
        </Link>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          aria-label={item.label}
          onClick={() => setOpen((value) => !value)}
          className="text-foreground/70 hover:text-foreground focus-visible:ring-ring/50 rounded-sm focus-visible:ring-2 focus-visible:outline-none"
        >
          <ChevronDown
            aria-hidden
            className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")}
          />
        </button>
      </span>

      <div
        id={id}
        className={cn(
          "absolute top-full start-1/2 z-50 pt-3 transition-[opacity,translate] duration-200 ltr:-translate-x-1/2 rtl:translate-x-1/2",
          open ? "visible opacity-100" : "pointer-events-none invisible -translate-y-1 opacity-0"
        )}
      >
        <ul className="border-border bg-popover/95 text-popover-foreground w-64 rounded-2xl border p-2 shadow-lg backdrop-blur-xl">
          {item.children?.map((child) => (
            <li key={child.href}>
              <Link
                href={child.href}
                onClick={() => setOpen(false)}
                className="hover:bg-muted focus-visible:bg-muted flex flex-col gap-0.5 rounded-xl px-3 py-2.5 transition-colors focus-visible:outline-none"
              >
                <span className="text-foreground text-sm font-medium">{child.label}</span>
                <span className="text-muted-foreground text-xs">{child.hint}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname()

  return (
    <nav className="hidden items-center gap-7 text-sm lg:flex">
      {items.map((item) => {
        const active =
          pathname === item.href || (item.children ?? []).some((child) => pathname === child.href)
        if (item.children?.length) {
          return <NavDropdown key={item.href} item={item} active={active} />
        }
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(navLinkClass, active && "text-foreground after:scale-x-100")}
          >
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}
