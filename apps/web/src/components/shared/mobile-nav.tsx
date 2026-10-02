"use client"

import * as React from "react"
import { Menu } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"

import { LucentLogo } from "@/components/brand/logo"
import { LocaleSwitcher } from "@/components/locale-switcher"
import { CurrencySwitcher } from "@/components/shared/currency-switcher"
import { ThemeToggle } from "@/components/theme-toggle"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Link } from "@/i18n/navigation"

const NAV_ITEMS = [
  { key: "product", href: "/features" },
  /* under Platform, as on the desktop bar's dropdown */
  { key: "rental", href: "/rental", nested: true },
  { key: "sales", href: "/sales", nested: true },
  { key: "developers", href: "/developers", nested: true },
  { key: "demo", href: "/live-demo", nested: true },
  { key: "pricing", href: "/pricing" },
  { key: "about", href: "/about" },
  { key: "contact", href: "/contact" },
] as const

export function MobileNav() {
  const t = useTranslations("nav")

  const locale = useLocale()
  const [open, setOpen] = React.useState(false)

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          /* pointer-coarse: taller thumb target; width stays on the bar's budget */
          className="lg:hidden pointer-coarse:h-10"
          aria-label={t("openMenu")}
        >
          <Menu className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side={locale === "ar" ? "left" : "right"} className="w-72">
        <SheetHeader>
          <SheetTitle>
            <LucentLogo />
          </SheetTitle>
        </SheetHeader>
        <nav className="flex flex-col gap-1 px-4">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              onClick={() => setOpen(false)}
              className={
                "nested" in item
                  ? "text-foreground/80 hover:bg-muted focus-visible:bg-muted ms-4 rounded-lg border-s border-border px-3 py-2 text-sm transition-colors"
                  : "text-foreground/90 hover:bg-muted focus-visible:bg-muted rounded-lg px-3 py-2.5 text-base transition-colors"
              }
            >
              {t(item.key)}
            </Link>
          ))}
        </nav>
        {/* THE THREE SETTINGS, MOVED OFF THE BAR (founder, phone pass: "the
            header in the mobile version is SO FULL"). Currency, language and
            theme used to sit beside the hamburger, which put four controls
            plus the logo on a 390px row — the bar was doing the work of a
            settings panel while the menu beside it sat half empty. They are
            preferences, not navigation, so they belong where a reader goes
            looking for them rather than in the line of thumbs.

            They stay in the header from lg, where there is room and where a
            desktop reader expects them: the header hides them below lg, this
            shows them below lg, and neither width ever has both. */}
        <div className="mt-auto flex flex-col gap-4 px-4 pb-6">
          {/* No heading over these three (founder: "remove the Settings, why
              is it there") - a currency, a language and a theme control need
              no caption; the border alone parts them from the links above. */}
          <div className="border-border/60 flex items-center justify-center gap-1.5 border-t pt-5">
            {/* side="top": this row lives at the sheet's foot, so the menus
                open UPWARD — downward ran off the screen (founder) */}
            <CurrencySwitcher side="top" />
            <LocaleSwitcher side="top" />
            <ThemeToggle />
          </div>

          <Button variant="luminous" size="xl" className="w-full" asChild>
            <Link href="/demo" onClick={() => setOpen(false)}>
              {t("bookDemo")}
            </Link>
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
