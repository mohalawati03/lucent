"use client"

import * as React from "react"
import {
  Building2Icon,
  ChevronDown,
  Grid3x3Icon,
  HandshakeIcon,
  LayoutGridIcon,
  MonitorPlayIcon,
  type LucideIcon,
} from "lucide-react"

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

/* A dropdown row's glyph, named rather than passed: the header is a server
   component, and a component cannot cross into this client file as a prop. */
const CHILD_ICONS = {
  rental: Building2Icon,
  sales: HandshakeIcon,
  developers: Grid3x3Icon,
  overview: LayoutGridIcon,
  demo: MonitorPlayIcon,
} satisfies Record<string, LucideIcon>

export type NavItem = {
  label: string
  href: string
  /** A dropdown under the item (founder: "Live demo" lives under Platform). */
  children?: { label: string; hint: string; href: string; icon: keyof typeof CHILD_ICONS }[]
}

/**
 * An item with children: the label still links to its own page, and the
 * panel opens on hover, on keyboard focus anywhere inside it, or from the
 * chevron button — and closes on leaving, on Escape, or on choosing a link.
 */
function NavDropdown({
  item,
  active,
  pathname,
}: {
  item: NavItem
  active: boolean
  pathname: string
}) {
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
          /* a 24px target around the 14px chevron (WCAG 2.5.8), pulled back by
             the negative margin so the label and chevron keep their spacing */
          className="text-foreground/70 hover:text-foreground focus-visible:ring-ring/50 -ms-1 -me-1 inline-flex size-6 items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:outline-none"
        >
          <ChevronDown
            aria-hidden
            className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")}
          />
        </button>
      </span>

      {/* THE PANEL (founder, 2026-09-28: "make it more clean"). A plain card
          on a hairline ring and one soft, low shadow — no blur, no heavy
          border — holding one row per page: a small ice tile with the page's
          glyph, the name, and a hint short enough to stay on one line. The
          page you are on is marked the same way hover marks a row. pt-3 is
          the invisible bridge the pointer crosses from the label. */}
      <div
        id={id}
        className={cn(
          "absolute top-full start-1/2 z-50 pt-3 transition-[opacity,translate] duration-150 ease-out ltr:-translate-x-1/2 rtl:translate-x-1/2",
          open ? "visible opacity-100" : "pointer-events-none invisible -translate-y-1 opacity-0"
        )}
      >
        <ul className="bg-popover text-popover-foreground ring-border/70 w-72 rounded-2xl p-1.5 shadow-[0_18px_40px_-20px_rgb(15_23_42/0.35)] ring-1">
          {item.children?.map((child) => {
            const Icon = CHILD_ICONS[child.icon]
            const here = pathname === child.href
            return (
              <li key={child.href}>
                <Link
                  href={child.href}
                  onClick={() => setOpen(false)}
                  aria-current={here ? "page" : undefined}
                  className={cn(
                    "group/row flex items-center gap-3 rounded-xl p-2.5 transition-colors focus-visible:outline-none",
                    "hover:bg-muted/70 focus-visible:bg-muted/70",
                    here && "bg-muted/70"
                  )}
                >
                  <span
                    aria-hidden
                    className="bg-ice-veil text-foreground/75 group-hover/row:text-foreground flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors"
                  >
                    <Icon className="size-[1.125rem]" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-foreground text-sm leading-5 font-medium">{child.label}</span>
                    <span className="text-muted-foreground truncate text-xs leading-4">{child.hint}</span>
                  </span>
                </Link>
              </li>
            )
          })}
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
          return <NavDropdown key={item.href} item={item} active={active} pathname={pathname} />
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
