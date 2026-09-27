"use client"

import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"

/** The partner's two pages, the current one marked. */
export const PartnerNav = ({ links }: { links: { href: string; label: string }[] }) => {
  const pathname = usePathname()
  return (
    <nav className="flex items-center gap-1">
      {links.map((link) => {
        const active = pathname === link.href
        return (
          <a
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "h-9 rounded-full px-3 text-sm leading-9 transition-colors",
              active
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            {link.label}
          </a>
        )
      })}
    </nav>
  )
}
