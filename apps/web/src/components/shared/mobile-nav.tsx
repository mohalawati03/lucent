"use client"

import * as React from "react"
import { Menu } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"

import { LucentLogo } from "@/components/brand/logo"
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
  { key: "product", href: "/product" },
  { key: "about", href: "/about" },
  { key: "faq", href: "/faq" },
  { key: "contact", href: "/contact" },
] as const

export function MobileNav() {
  const t = useTranslations("nav")
  const cta = useTranslations("common.cta")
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
          {NAV_ITEMS.map(({ key, href }) => (
            <Link
              key={key}
              href={href}
              onClick={() => setOpen(false)}
              className="text-foreground/90 hover:bg-muted focus-visible:bg-muted rounded-lg px-3 py-2.5 text-base transition-colors"
            >
              {t(key)}
            </Link>
          ))}
        </nav>
        <div className="mt-auto px-4 pb-6">
          <Button variant="luminous" size="xl" className="w-full" asChild>
            <Link href="/contact" onClick={() => setOpen(false)}>
              {cta("requestAccess")}
            </Link>
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
