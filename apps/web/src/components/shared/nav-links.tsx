"use client"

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

export function NavLinks({
  items,
}: {
  items: { label: string; href: string }[]
}) {
  const pathname = usePathname()

  return (
    <nav className="hidden items-center gap-7 text-sm lg:flex">
      {items.map(({ label, href }) => {
        const active = pathname === href
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              navLinkClass,
              active && "text-foreground after:scale-x-100"
            )}
          >
            {label}
          </Link>
        )
      })}
    </nav>
  )
}
